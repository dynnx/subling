import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';
const SL = load('content/presets.js');
const { Presets: P, tones: T } = SL;

test('presets: every play mode sits in exactly one group', () => {
  const ids = P.MODE_GROUPS.flatMap(([, list]) => list);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual([...ids].sort(), ['custom', 'default', 'focus1t', 'hybrid', 'listening', 'newWords', 'primed', 'reading', 'showOnPause']);
  assert.deepEqual(P.MODE_GROUPS.map(([h]) => h), ['Just watch', 'Pause for me', 'Test me']);
});

test('presets: the defaults are Relax with the Boxed look', () => {
  assert.equal(P.presetOf({}), 'relax');
  assert.equal(P.lookOf({}), 'boxed');
});

test('presets: each preset and look is found again from the settings it writes', () => {
  for (const [id, , , set] of P.PRESETS) assert.equal(P.presetOf({ ...set }), id);
  for (const [id, , , set] of P.LOOKS) assert.equal(P.lookOf({ ...set }), id);
  assert.equal(P.lookOf({ subShade: true, subShadeOpacity: 0.745, subtitleScale: 1.0001, secondaryScale: 1 }), 'boxed', 'stepper rounding still matches');
});

test('presets: a mix that is no preset or look gives an empty name', () => {
  assert.equal(P.presetOf({ playMode: 'newWords' }), '');
  assert.equal(P.presetOf({ playMode: 'default', translationMode: 'blur' }), '');
  assert.equal(P.lookOf({ subtitleScale: 1.3 }), '');
});

test('tones: pinyin is cut into one syllable per character, with its tone', () => {
  const cut = (r, n) => (T.split(r, n) || []).map((x) => x.syl + x.tone);
  assert.deepEqual(cut('wǒjiā', 2), ['wǒ3', 'jiā1']);
  assert.deepEqual(cut("xī'ān", 2), ['xī1', 'ān1']);
  assert.deepEqual(cut('xīān', 2), ['xī1', 'ān1']);
  assert.deepEqual(cut('zhōngguó', 2), ['zhōng1', 'guó2']);
  assert.deepEqual(cut('túshūguǎn', 3), ['tú2', 'shū1', 'guǎn3']);
  assert.deepEqual(cut('nǐ hǎo', 2), ['nǐ3', 'hǎo3']);
  assert.deepEqual(cut('shénme', 2), ['shén2', 'me5']);
});

test('tones: readings that do not fit give null (no colours rather than wrong ones)', () => {
  assert.equal(T.split('abc', 2), null);
  assert.equal(T.split('nǐ', 3), null);
  assert.equal(T.split('wǒǎ', 1), null, 'two tone marks are never one syllable');
  assert.equal(T.split('', 1), null);
});

test('tones: on for Chinese unless turned off', () => {
  assert.equal(T.on({ toneColors: true }, 'zh-CN'), true);
  assert.equal(T.on({}, 'zh'), true);
  assert.equal(T.on({ toneColors: false }, 'zh'), false);
  assert.equal(T.on({}, 'ja'), false);
  assert.equal(T.isChinese('zh-Hant'), true);
  assert.equal(T.isChinese('es'), false);
});

test('tones: the setting and the bar pins travel with sync', () => {
  const SLs = load('shared/settings.js', 'bg/sync.js');
  const p = SLs.sync.settingsPatch({ toneColors: false, barPins: ['dashboard'] });
  assert.equal(p.toneColors, false);
  assert.deepEqual(p.barPins, ['dashboard']);
});
