// Every build target holds exactly what it needs (scripts/check-build.mjs), and the checker catches
// what it should.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkBuild } from '../scripts/check-build.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('chrome, firefox, safari and app builds are complete and clean', () => {
  const out = mkdtempSync(join(tmpdir(), 'subling-build-'));
  try {
    // build.mjs checks each target itself and exits non-zero on a problem.
    execFileSync(process.execPath, [join(root, 'scripts/build.mjs'), 'chrome', 'firefox', 'safari', 'app'], {
      cwd: root,
      env: Object.assign({}, process.env, { SUBLING_DIST: out }),
      stdio: 'pipe',
    });
    for (const [t, dir] of [['chrome', 'chrome'], ['firefox', 'firefox'], ['safari', 'safari'], ['app', 'app/Web']]) {
      const { errors, files } = checkBuild(join(out, dir), t);
      assert.deepEqual(errors, [], t);
      assert.ok(files.includes('manifest.json') && files.length > 40, t);
    }
    assert.ok(existsSync(join(out, 'chrome/offscreen/offscreen.html')));
    for (const t of ['firefox', 'safari', 'app/Web']) assert.ok(!existsSync(join(out, t, 'offscreen')), t);
    // The side panel ("Subling beside the page") is Chrome's alone.
    assert.ok(existsSync(join(out, 'chrome/sidepanel/panel.html')));
    assert.equal(JSON.parse(readFileSync(join(out, 'chrome/manifest.json'), 'utf8')).side_panel.default_path, 'sidepanel/panel.html');
    for (const t of ['firefox', 'safari', 'app/Web']) {
      assert.ok(!existsSync(join(out, t, 'sidepanel')), t);
      const m = JSON.parse(readFileSync(join(out, t, 'manifest.json'), 'utf8'));
      assert.ok(!m.side_panel && !m.permissions.includes('sidePanel'), t);
    }
    const ff = JSON.parse(readFileSync(join(out, 'firefox/manifest.json'), 'utf8'));
    assert.ok(!ff.permissions.includes('offscreen') && !ff.permissions.includes('tabCapture'));
    assert.ok(!('allow-capture' in ff.commands), 'no tab capture shortcut where there is no tab capture');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('the Mac build (Subling for the Mac) is complete, with the mpv bridge just before main.js', () => {
  const out = mkdtempSync(join(tmpdir(), 'subling-build-'));
  try {
    execFileSync(process.execPath, [join(root, 'scripts/build.mjs'), 'mac'], {
      cwd: root,
      env: Object.assign({}, process.env, { SUBLING_DIST: out }),
      stdio: 'pipe',
    });
    const dir = join(out, 'mac/Web');
    assert.deepEqual(checkBuild(dir, 'mac').errors, []);
    const mac = JSON.parse(readFileSync(join(dir, 'mac/app.json'), 'utf8'));
    const i = mac.content.indexOf('mac/mpv-glue.js');
    assert.ok(i > 0 && mac.content[i + 1] === 'content/main.js', 'the bridge runs right before main.js');
    assert.equal(mac.content[i - 1], 'mac/flow.js', 'the flowing lyrics, after the player they draw for');
    assert.ok(mac.content.indexOf('content/player.js') < i && mac.content.indexOf('content/sites.js') < i);
    assert.ok(!mac.content.includes('ios/ios-content.js'), 'no iPhone touch sheets on the Mac');
    assert.ok(!mac.content.includes('ios/ios-ears.js'), 'the iPhone app listens to the stream by itself; the Mac has its own way');
    assert.ok(existsSync(join(dir, mac.overlay)));
    assert.ok(existsSync(join(dir, 'ios/engine.html')) && existsSync(join(dir, 'ios/shim.js')), 'the engine the app runs');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('Firefox background scripts are the ones the service worker imports, in the same order', () => {
  const bg = readFileSync(join(root, 'src/bg/background.js'), 'utf8');
  const imported = /importScripts\(([^)]*)\)/.exec(bg)[1].match(/'[^']+'/g).map((s) => s.slice(1, -1).replace(/^\.\.\//, '').replace(/^(?!shared\/)/, 'bg/'));
  const build = readFileSync(join(root, 'scripts/build.mjs'), 'utf8');
  const BG = /const BG = (\[[^\]]*\])/.exec(build)[1].match(/'[^']+'/g).map((s) => s.slice(1, -1));
  assert.deepEqual(BG, imported.concat('bg/background.js'));
});

function fixture(files) {
  const dir = mkdtempSync(join(tmpdir(), 'subling-check-'));
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), text);
  }
  return dir;
}

test('the build check finds missing, unused and stray files', () => {
  const dir = fixture({
    'manifest.json': JSON.stringify({
      icons: { 16: 'icons/a.png' },
      action: { default_popup: 'popup/popup.html' },
      background: { service_worker: 'bg/bg.js' },
      content_scripts: [{ js: ['content/a.js', 'content/gone.js'] }],
    }),
    'icons/a.png': '',
    'popup/popup.html': '<link rel="stylesheet" href="popup.css"><script src="../shared/x.js"></script><a href="https://example.com">x</a><a href="#top">top</a>',
    'popup/popup.css': '.a { background: url("../icons/missing.png") } .b { background: url(data:image/png;base64,AA) }',
    'bg/bg.js': "importScripts('net.js'); chrome.runtime.getURL('home/home.html#x'); chrome.tabs.create({ url: chrome.runtime.getURL(`cards/cards.html`) });",
    'bg/net.js': '',
    'content/a.js': '',
    'home/home.html': '',
    'unused.js': '',
    'bg/bg.js.map': '{}',
    '.DS_Store': '',
    'test/a.test.mjs': '',
  });
  try {
    const { errors } = checkBuild(dir, 'chrome');
    const has = (re) => assert.ok(errors.some((e) => re.test(e)), `${re} in\n${errors.join('\n')}`);
    has(/content\/gone\.js is missing/);
    has(/shared\/x\.js is missing/);
    has(/icons\/missing\.png is missing/);
    has(/cards\/cards\.html is missing/);
    has(/^unused\.js: nothing uses it/);
    has(/bg\/bg\.js\.map: does not belong/);
    has(/\.DS_Store: does not belong/);
    has(/test\/a\.test\.mjs: does not belong/);
    assert.ok(!errors.some((e) => /net\.js|home\.html|example\.com|#top|data:/.test(e)), errors.join('\n'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the build check finds inline scripts, which MV3 pages never run', () => {
  const page = (html) => fixture({ 'manifest.json': JSON.stringify({ options_ui: { page: 'o.html' } }), 'o.html': html, 'o.js': '' });
  const ok = page('<script src="o.js"></script><button data-on="x" title="one=1">x</button>');
  const inline = page('<script>alert(1)</script>');
  const handler = page('<script src="o.js"></script><img src="" onerror="x()">');
  try {
    assert.deepEqual(checkBuild(ok, 'chrome').errors, []);
    assert.match(checkBuild(inline, 'chrome').errors.join('\n'), /o\.html: inline script/);
    assert.match(checkBuild(handler, 'chrome').errors.join('\n'), /o\.html: inline script or on… handler/);
  } finally {
    for (const d of [ok, inline, handler]) rmSync(d, { recursive: true, force: true });
  }
});

test('the build check knows the Chrome-only offscreen document', () => {
  const files = {
    'manifest.json': JSON.stringify({ background: { scripts: ['bg.js'] } }),
    'bg.js': "chrome.offscreen && chrome.offscreen.createDocument({ url: 'offscreen/offscreen.html' });",
  };
  const ff = fixture(files);
  const ch = fixture(Object.assign({}, files, { 'offscreen/offscreen.html': '' }));
  const stray = fixture(Object.assign({}, files, { 'offscreen/offscreen.html': '' }));
  try {
    assert.deepEqual(checkBuild(ff, 'firefox').errors, []);
    assert.deepEqual(checkBuild(ch, 'chrome').errors, []);
    assert.match(checkBuild(stray, 'safari').errors.join('\n'), /offscreen\/offscreen\.html: Chrome only/);
    assert.match(checkBuild(ff, 'chrome').errors.join('\n'), /offscreen\/offscreen\.html is missing/);
  } finally {
    for (const d of [ff, ch, stray]) rmSync(d, { recursive: true, force: true });
  }
});
