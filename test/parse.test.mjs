import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
const SL = load('shared/langs.js', 'shared/settings.js', 'content/parse.js');
const P = SL.parse;

test('WebVTT with header, tags, settings and karaoke timestamps', () => {
  const vtt = `WEBVTT
X-TIMESTAMP-MAP=MPEGTS:900000,LOCAL:00:00:00.000

NOTE a comment

1
00:00:01.000 --> 00:00:03.500 align:center line:90%
<c.japanese><c.bg_transparent>こんにちは</c.bg_transparent></c.japanese>

00:00:04.000 --> 00:00:06.000
<v Ana>¿Qué <i>tal</i>?</v>
<00:00:05.000>Bien &amp; tú

01:02:03.250 --> 01:02:04.000
Late line`;
  const cues = P.parseVTT(vtt);
  assert.equal(cues.length, 3);
  assert.deepEqual(cues[0], { start: 1, end: 3.5, text: 'こんにちは' });
  assert.equal(cues[1].text, '¿Qué tal?\nBien & tú');
  assert.equal(cues[2].start, 3723.25);
  assert.equal(P.sniff(vtt), 'vtt');
});

test('SRT with CRLF and BOM', () => {
  const srt = '﻿1\r\n00:00:01,500 --> 00:00:02,000\r\nHola\r\n\r\n2\r\n00:00:02,500 --> 00:00:04,000\r\n<i>Adiós</i>\r\nmundo\r\n';
  assert.equal(P.sniff(srt), 'srt');
  const cues = P.parseAny(srt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].start, 1.5);
  assert.equal(cues[1].text, 'Adiós\nmundo');
});

test('TTML (Netflix style ticks, spans, br)', () => {
  const ttml = `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ttp:tickRate="10000000">
<body><div>
<p begin="10000000t" end="25000000t" region="r1"><span style="s1">Je ne sais</span><br/><span>pas.</span></p>
<p begin="00:00:03.000" end="00:00:04.500">Deuxième</p>
<p begin="5s" dur="1.5s">Troisième</p>
</div></body></tt>`;
  assert.equal(P.sniff(ttml), 'ttml');
  const cues = P.parseAny(ttml);
  assert.equal(cues.length, 3);
  assert.deepEqual(cues[0], { start: 1, end: 2.5, text: 'Je ne sais\npas.' });
  assert.equal(cues[1].end, 4.5);
  assert.equal(cues[2].end, 6.5);
});

test('TTML with namespace prefixes and frames', () => {
  const ttml = `<tt:tt xmlns:tt="http://www.w3.org/ns/ttml" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ttp:frameRate="25"><tt:body><tt:div>
<tt:p begin="00:00:01:12" end="00:00:02:00">Hallo <tt:br/>Welt</tt:p></tt:div></tt:body></tt:tt>`;
  const cues = P.parseAny(ttml);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].start, 1 + 12 / 25);
  assert.equal(cues[0].text, 'Hallo\nWelt');
});

test('ASS skips signs and drawings, keeps dialogue', () => {
  const ass = `[Script Info]
Title: x

[V4+ Styles]
Format: Name, Fontname

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:02.50,Default,,0,0,0,,{\\an8}おはよう、\\N世界
Dialogue: 0,0:00:03.00,0:00:04.00,Sign_Title,,0,0,0,,KONBINI
Dialogue: 0,0:00:05.00,0:00:06.00,Default,,0,0,0,,{\\p1}m 0 0 l 10 10{\\p0}
Dialogue: 0,0:00:07.00,0:00:08.00,Default,,0,0,0,,Commas, are, fine`;
  const cues = P.parseAny(ass);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, 'おはよう、\n世界');
  assert.equal(cues[1].text, 'Commas, are, fine');
});

test('YouTube json3, overlapping auto captions are clipped', () => {
  const j = JSON.stringify({
    events: [
      { tStartMs: 0, dDurationMs: 5000, segs: [{ utf8: 'uno ' }, { utf8: 'dos' }] },
      { tStartMs: 2000, dDurationMs: 1000, segs: [{ utf8: '\n' }] },
      { tStartMs: 3000, dDurationMs: 2000, segs: [{ utf8: 'tres' }] },
      { tStartMs: 6000, dDurationMs: 1000 },
    ],
  });
  assert.equal(P.sniff(j), 'json3');
  const cues = P.parseAny(j);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, 'uno dos');
  assert.equal(cues[0].end, 3);
});

test('YouTube srv1 xml', () => {
  const x = '<?xml version="1.0"?><transcript><text start="1.5" dur="2">I&amp;#39;m here</text><text start="4" dur="1">ok</text></transcript>';
  const cues = P.parseAny(x);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, "I'm here");
});

test('segment duplicates merge', () => {
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nsame\n\n00:00:02.000 --> 00:00:03.000\nsame\n\n00:00:04.000 --> 00:00:05.000\nother';
  const cues = P.parseVTT(vtt);
  assert.equal(cues.length, 2);
  assert.equal(cues[0].end, 3);
});

test('toSRT round trip', () => {
  const cues = [{ start: 1.25, end: 2, text: 'a' }, { start: 3661.5, end: 3662, text: 'b\nc' }];
  const back = P.parseAny(P.toSRT(cues));
  assert.deepEqual(back, cues);
});

test('garbage returns nothing', () => {
  assert.deepEqual(P.parseAny('<html><body>hi</body></html>'), []);
  assert.equal(P.sniff('just text'), null);
});

test('thumbnail sprites and data tracks in WebVTT are not subtitles', () => {
  const sprite = `WEBVTT

00:00:00.000 --> 00:00:10.000
122709-001-A_SPR_000000.jpg#xywh=0,0,240,135

00:00:10.000 --> 00:00:20.000
122709-001-A_SPR_000000.jpg#xywh=240,0,240,135

00:00:20.000 --> 00:00:30.000
https://cdn.example/thumbs/3.png
`;
  assert.deepEqual(P.parseAny(sprite), []);
  const json = `WEBVTT

00:00:00.000 --> 00:00:10.000
{"chapter": 1, "title": "Intro"}
`;
  assert.deepEqual(P.parseAny(json), []);
  // A real line that happens to name a file stays.
  const real = `WEBVTT

00:00:01.000 --> 00:00:03.000
Open photo.jpg, then send it.

00:00:04.000 --> 00:00:06.000
¿Dónde está la biblioteca?
`;
  assert.equal(P.parseAny(real).length, 2);
});

test('SRT without blank lines between cues, or with spaces on them, keeps every cue', () => {
  const srt = '﻿1\n00:00:01,000 --> 00:00:02,000\nHello\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n  \n3\n00:00:05,000 --> 00:00:06,000\n<font color="#fff">Third</font>\n \t\n4\r\n00:00:07:500 --> 00:00:08:000\r\nColon before the milliseconds';
  assert.equal(P.sniff(srt), 'srt');
  assert.deepEqual(P.parseAny(srt), [
    { start: 1, end: 2, text: 'Hello' },
    { start: 3, end: 4, text: 'World' },
    { start: 5, end: 6, text: 'Third' },
    { start: 7.5, end: 8, text: 'Colon before the milliseconds' },
  ]);
  // a line of text with an arrow is still text
  assert.equal(P.parseVTT('WEBVTT\n\n00:01.000 --> 00:02.000 line:0\nA --> B\n')[0].text, 'A --> B');
});

test('TTML: indentation is not a line break, single quotes, an empty <p/>, timing on spans', () => {
  const ttml = `<?xml version="1.0" encoding="utf-8"?>
<!-- ${'x'.repeat(3000)} -->
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttp="http://www.w3.org/ns/ttml#parameter" ttp:tickRate='1000'>
  <body><div>
    <p begin='1000t' end='2000t'>
      <span style="s1">Hello</span>
      <span>world</span><br/>
      again
    </p>
    <p begin="00:00:02.500" end="00:00:02.600"/>
    <p begin="00:00:03.000" end="00:00:04.000">Next</p>
    <p><span begin="00:00:05.000" end="00:00:05.500">Ka</span><span begin="00:00:05.500" end="00:00:06.000">ra</span></p>
  </div></body>
</tt>`;
  assert.equal(P.sniff(ttml), 'ttml', 'the root after a long comment');
  assert.deepEqual(P.parseAny(ttml), [
    { start: 1, end: 2, text: 'Hello world\nagain' },
    { start: 3, end: 4, text: 'Next' },
    { start: 5, end: 6, text: 'Kara' },
  ]);
});

test('ASS: translator notes in braces, karaoke tags, soft and hard breaks are hidden or broken', () => {
  const ass = `﻿[Script Info]
ScriptType: v4.00+

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Comment: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,not shown
Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,{\\k20}Ka{\\k30}ra{\\kf40}oke{TL: a note}\\Nnext\\hline`;
  assert.deepEqual(P.parseAny(ass), [{ start: 1, end: 2, text: 'Karaoke\nnext line' }]);
});

test('big and broken files parse quickly', () => {
  let srt = '';
  for (let i = 0; i < 30000; i++) srt += `${i + 1}\r\n00:${String(Math.floor(i / 60) % 60).padStart(2, '0')}:${String(i % 60).padStart(2, '0')},000 --> 00:${String(Math.floor(i / 60) % 60).padStart(2, '0')}:${String(i % 60).padStart(2, '0')},900\r\n<i>Line ${i}</i>\r\n\r\n`;
  let t = Date.now();
  assert.equal(P.parseAny(srt).length, 30000);
  // a cue full of unclosed tags and braces
  const bad = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n' + '<a'.repeat(30000) + '{\\'.repeat(30000) + '\n';
  assert.equal(P.parseAny(bad).length, 1);
  assert.ok(Date.now() - t < 1500, Date.now() - t + ' ms');
});

test('a line that only names a sound is told from one that is said', () => {
  for (const s of ['[music]', '(laughs)', '（笑）', '【拍手】', '♪ ♪', '♪', 'JOHN: (sighs)', '- [door opens]\n- [gasps]', '[tense music\ncontinues]'])
    assert.equal(P.soundOnly(s), true, s);
  for (const s of ['', ' ', 'Hello', '[music] Hello', '♪ Let it go ♪', "(I'm over here!)", '...', 'JOHN: Hi (laughs)', '（もう帰らなきゃいけない時間だと思う）'])
    assert.equal(P.soundOnly(s), false, s);
});
