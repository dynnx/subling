import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
const SL = load('shared/langs.js', 'content/why.js');
const base = { tracks: [], primary: null, target: 'es', native: 'en', subsOn: true, canMake: false, errors: [] };
const acts = (r) => r.steps.map((s) => s.fix && s.fix.act).filter(Boolean);

test('why: no subtitles at all says so, with CC, make-from-sound and import as the fixes', () => {
  const r = SL.why({ ...base, canMake: true }, [], '1.0');
  assert.match(r.title, /no subtitles/);
  assert.match(r.steps[0].text, /CC/);
  assert.deepEqual(acts(r), ['made-start', 'load']);
  assert.deepEqual(acts(SL.why(base, [], '1.0')), ['load'], 'no make button where it cannot make them');
});

test('why: subtitles in another language offer to learn that one', () => {
  const r = SL.why({ ...base, tracks: [{ lang: 'fr', lines: 400 }], primary: { lang: 'fr', lines: 400 } }, [], '1.0');
  assert.match(r.title, /French, not Spanish/);
  const learn = r.steps.find((s) => s.fix && s.fix.act === 'learn');
  assert.equal(learn.fix.code, 'fr');
  assert.equal(learn.fix.label, 'Learn French');
});

test('why: only your own language found: no offer to learn it', () => {
  const r = SL.why({ ...base, tracks: [{ lang: 'en', lines: 300 }] }, [], '1.0');
  assert.match(r.title, /English subtitles, none in Spanish/);
  assert.ok(!acts(r).includes('learn'));
});

test('why: an older copy or two overlays: reload first', () => {
  const old = SL.why(base, [{ loaded: true, version: '0.9' }, { loaded: true, version: '1.0' }], '1.0');
  assert.match(old.title, /older copy/);
  assert.deepEqual(acts(old), ['reload']);
  assert.deepEqual(acts(SL.why(base, [{ loaded: true, version: '1.0', overlays: 2 }], '1.0')), ['reload']);
});

test('why: hidden subtitles, errors, and working subtitles', () => {
  assert.deepEqual(acts(SL.why({ ...base, subsOn: false }, [], '1.0')), ['subs-on']);
  const err = SL.why({ ...base, errors: [{ msg: 'boom' }] }, [], '1.0');
  assert.match(err.steps[err.steps.length - 1].text, /boom/);
  const ok = SL.why({ ...base, tracks: [{ lang: 'es', lines: 10 }], primary: { lang: 'es', lines: 10 } }, [], '1.0');
  assert.equal(ok.steps.length, 0);
});
