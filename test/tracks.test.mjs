import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

// core.js and tracks.js expect a browser; give them the little they touch at load.
globalThis.chrome = globalThis.chrome || { runtime: {}, i18n: null, storage: { local: {}, sync: {}, onChanged: { addListener() {} } } };
globalThis.window = globalThis.window || globalThis;
globalThis.addEventListener = globalThis.addEventListener || (() => {});
globalThis.removeEventListener = globalThis.removeEventListener || (() => {});
globalThis.location = globalThis.location || new URL('https://example.com/');
globalThis.document = globalThis.document || { addEventListener() {}, documentElement: {}, createElement: () => ({ style: {} }) };
const SL = load('shared/langs.js', 'shared/settings.js', 'content/core.js', 'content/parse.js', 'content/tracks.js');

test('language from the link: file names and HLS/DASH folders', () => {
  assert.equal(SL.langFromUrl('https://cdn.example/movie/subs_es.vtt'), 'es');
  assert.equal(SL.langFromUrl('https://x.plutotv.net/clip/720pDRM/hls/text_en_cc/seg_12.vtt'), 'en');
  assert.equal(SL.langFromUrl('https://cdn.example/a/subs/es-419/3.vtt?x=1'), 'es');
  assert.equal(SL.langFromUrl('https://cdn.example/a/fr/seg_4.webvtt'), 'fr');
  // Folders that only look like codes are not languages.
  assert.equal(SL.langFromUrl('https://cdn.example/a/hls/seg_4.vtt'), '');
  assert.equal(SL.langFromUrl('https://cdn.example/a/text_cc/seg_4.vtt'), '');
});

test('a few short captions trust the link over the detector', async () => {
  let asked = 0;
  SL.detectLang = async () => {
    asked++;
    return { lang: 'sm', pct: 98 }; // what Chrome's detector says for "(UPBEAT MUSIC PLAYING)"
  };
  const cues = [{ start: 1, end: 2, text: '(UPBEAT MUSIC PLAYING)' }, { start: 3, end: 4, text: '(FAMILY PLAYING)' }];
  assert.equal(await SL.guessTrackLang('https://x.plutotv.net/hls/text_en_cc/seg_1.vtt', cues), 'en');
  assert.equal(asked, 0);
  // No language in the link and too little text: the detector's answer is not trusted at 60 %+ alone.
  SL.detectLang = async () => ({ lang: 'sm', pct: 98 });
  const tiny = [{ start: 1, end: 2, text: '(MUSIC)' }];
  assert.equal(await SL.guessTrackLang('https://cdn.example/seg_1.vtt', tiny), 'sm'); // still the last resort
  // Plenty of text: the detector decides, even against the link.
  SL.detectLang = async () => ({ lang: 'de', pct: 97 });
  const long = Array.from({ length: 40 }, (_, i) => ({ start: i, end: i + 1, text: 'Das ist ein ziemlich langer deutscher Satz Nummer ' + i }));
  assert.equal(await SL.guessTrackLang('https://cdn.example/subs_en.vtt', long), 'de');
});
