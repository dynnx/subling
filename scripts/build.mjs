// Builds dist/chrome and dist/firefox from src/, and zips each one.
//   node scripts/build.mjs            -> chrome + firefox
//   node scripts/build.mjs chrome     -> one
//   node scripts/build.mjs safari     -> dist/safari (no zip), the optional Safari extension of the iPhone/iPad app.
//                                        Xcode copies it into the Safari extension (see docs/IOS.md).
//   node scripts/build.mjs app        -> dist/app/Web (no zip), the web code the iPhone/iPad app runs itself:
//                                        src/ as it is, plus ios/web (the chrome.* shim, engine page, iPhone
//                                        overlay). The app target bundles it as the folder "Web".
//   npm run build:ios                 -> app + safari
//   node scripts/build.mjs mac        -> dist/mac/Web: the app's web code plus mac/web (the overlay page laid
//                                        over Harbor's video and the bridge to mpv), for Subling for the Mac
//                                        (mac/, docs/HARBOR.md). mac/scripts/build-app.sh bundles it.
// Each build is checked by scripts/check-build.mjs (nothing missing, nothing extra); a problem fails it.
// SUBLING_DIST=<folder> builds there instead of dist/ (the tests use it).
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBuild } from './check-build.mjs';
import { vendor } from './vendor.mjs';
import { expandBoot, BOOT } from './content-files.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const dist = process.env.SUBLING_DIST ? resolve(process.env.SUBLING_DIST) : join(root, 'dist');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
// Chrome-only folders: the offscreen document and the side panel ("Subling beside the page").
const chromeOnly = (p) => /^[\\/](offscreen|sidepanel)([\\/]|$)/.test(p.slice(src.length));
const targets = process.argv.slice(2).length ? process.argv.slice(2) : ['chrome', 'firefox'];

const BG = ['shared/langs.js', 'shared/settings.js', 'shared/srs.js', 'shared/transcripts.js', 'bg/net.js', 'bg/pinyin-data.js', 'bg/pinyin.js', 'bg/slang-data.js', 'bg/slang.js', 'bg/translate.js', 'bg/dict.js', 'bg/anki.js', 'bg/cards.js', 'bg/sync.js', 'bg/home.js', 'bg/background.js'];

function manifestFor(target) {
  const m = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));
  m.version = pkg.version;
  if (target !== 'chrome') {
    // Chrome's side panel (sidepanel/): no such thing in Firefox, Safari or the apps.
    delete m.side_panel;
    m.permissions = m.permissions.filter((p) => p !== 'sidePanel');
  }
  // The AI subtitle engine compiles WebAssembly (offscreen/ears-ai.js); only Chrome has that page.
  if (target === 'chrome') m.content_security_policy = { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" };
  if (target === 'firefox') {
    m.background = { scripts: BG };
    m.permissions = m.permissions.filter((p) => !['offscreen', 'tabCapture'].includes(p));
    delete m.minimum_chrome_version;
    m.browser_specific_settings = {
      gecko: {
        id: 'subling@dynnx.github.io',
        strict_min_version: '140.0',
        data_collection_permissions: { required: ['websiteContent'] },
      },
    };
    // Tab capture is Chrome-only; its shortcut would only say so.
    if (m.commands) delete m.commands['allow-capture'];
  }
  // Chrome and Firefox add most content scripts only where a page needs them (content/boot.js).
  // The iPhone and Mac apps run them themselves, and Safari is left as it was: every file listed.
  if (target === 'app' || target === 'mac' || target === 'safari') expandBoot(m, src);
  if (target === 'app' || target === 'mac') {
    // Inside the iPhone app there is no browser: no offscreen documents, tab capture or commands.
    m.permissions = m.permissions.filter((p) => !['offscreen', 'tabCapture', 'contextMenus', 'scripting'].includes(p));
    delete m.minimum_chrome_version;
    delete m.commands;
    delete m.optional_permissions; // the app has its own reminder (ios Reminders.swift)
  }
  if (target === 'safari') {
    // The background stays a service worker (bg/background.js loads the rest with importScripts):
    // Safari 16.4+ runs MV3 service workers, and iPhone/iPad allow no persistent background page.
    // No offscreen documents or tab capture in Safari (the code feature-detects both).
    // nativeMessaging lets the extension ask the app for the sync token (docs/SYNC.md).
    m.permissions = m.permissions.filter((p) => !['offscreen', 'tabCapture'].includes(p)).concat('nativeMessaging');
    delete m.optional_permissions; // Safari: no notifications from extensions
    delete m.minimum_chrome_version;
    m.browser_specific_settings = { safari: { strict_min_version: '17.0' } };
    // world: "MAIN" content scripts are not reliable in every Safari version. The MAIN entry stays
    // (where Safari honours it, the page hooks are in place before the page's own scripts; where it
    // doesn't, inject.js sees the extension's world and stops), and a tiny loader in the extension's
    // world also adds content/inject.js to the page as a <script>. inject.js runs once either way.
    const isolated = m.content_scripts.find((c) => c.js.includes('content/core.js')) || m.content_scripts[0];
    isolated.js = [SAFARI_LOADER].concat(isolated.js);
    m.web_accessible_resources = (m.web_accessible_resources || []).concat([{ resources: ['content/inject.js'], matches: ['<all_urls>'] }]);
    // Tab capture is Chrome-only; its shortcut would do nothing here. (iPhone/iPad have no shortcuts.)
    if (m.commands) delete m.commands['allow-capture'];
  }
  return m;
}

/** Builds that list every content script don't need the loader (its list stays: background.js names it). */
function dropBoot(out) {
  rmSync(join(out, BOOT), { force: true });
}

function verify(out, target) {
  const { errors } = checkBuild(out, target);
  if (!errors.length) return;
  for (const e of errors) console.error(`${target}: ${e}`);
  throw new Error(`the ${target} build is not right (above)`);
}

const SAFARI_LOADER = 'content/inject-loader.js';
const SAFARI_LOADER_JS = `/* Subling (Safari) — puts content/inject.js into the page's own JavaScript world.
 * Generated by scripts/build.mjs for the Safari build only.
 * First as an inline script, so it runs before the page's own scripts (like world: "MAIN" does in
 * Chrome); where the page's Content Security Policy blocks inline scripts, as a <script src>. */
(function () {
  const api = globalThis.browser || globalThis.chrome;
  const url = api.runtime.getURL('content/inject.js');
  const root = document.head || document.documentElement;
  let ran = false;
  const seen = () => (ran = true);
  document.addEventListener('subling:page', seen, true);
  try {
    const x = new XMLHttpRequest();
    x.open('GET', url, false);
    x.send();
    if (x.responseText) {
      const s = document.createElement('script');
      s.textContent = x.responseText + '\\n//# sourceURL=' + url;
      root.appendChild(s);
      s.remove();
    }
  } catch {}
  document.removeEventListener('subling:page', seen, true);
  if (ran) return;
  try {
    const s = document.createElement('script');
    s.src = url;
    s.async = false;
    s.onload = s.onerror = () => s.remove();
    root.appendChild(s);
  } catch {}
})();
`;

mkdirSync(dist, { recursive: true });
for (const target of targets) {
  if (target === 'app' || target === 'mac') {
    buildApp(target);
    continue;
  }
  const out = join(dist, target);
  rmSync(out, { recursive: true, force: true });
  cpSync(src, out, {
    recursive: true,
    filter: (p) => !(target !== 'chrome' && chromeOnly(p)) && !/\.DS_Store$/.test(p),
  });
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifestFor(target), null, 2) + '\n');
  if (target === 'chrome') await vendor(join(out, 'vendor'));
  // A new id each build: an unpacked install reloads itself when it sees a new one (bg/background.js).
  writeFileSync(join(out, 'build.json'), JSON.stringify({ version: pkg.version, id: `${pkg.version}-${Date.now()}` }) + '\n');
  if (target === 'safari') {
    writeFileSync(join(out, SAFARI_LOADER), SAFARI_LOADER_JS);
    dropBoot(out);
  }
  verify(out, target);
  if (target === 'safari') {
    console.log(`built safari -> ${out}`);
    continue;
  }
  const zip = join(dist, `subling-${target}-${pkg.version}.zip`);
  rmSync(zip, { force: true });
  try {
    execFileSync('zip', ['-qr', '-X', zip, '.'], { cwd: out });
    console.log(`built ${target} -> ${zip}`);
  } catch {
    console.log(`built ${target} -> ${out} (zip not available)`);
  }
}

// ---------------------------------------------------------------------------------------- app
// The iPhone/iPad app runs the extension's own code in web views (docs/IOS.md, "How the app works"):
// the background scripts in a hidden engine page, the content scripts in the Watch browser, and the
// extension pages as they are. ios/web adds the chrome.* shim and the iPhone overlay. Swift reads
// ios/app.json for the script lists, so a change to the manifest's order reaches the app too.
function buildApp(target = 'app') {
  const out = join(dist, target, 'Web');
  rmSync(join(dist, target), { recursive: true, force: true });
  cpSync(src, out, {
    recursive: true,
    filter: (p) => !chromeOnly(p) && !/\.DS_Store$/.test(p),
  });
  const m = manifestFor(target);
  writeFileSync(join(out, 'manifest.json'), JSON.stringify(m, null, 2) + '\n');
  dropBoot(out);
  const iosWeb = join(root, 'ios', 'web');
  cpSync(iosWeb, join(out, 'ios'), { recursive: true, filter: (p) => !/\.DS_Store$/.test(p) });
  const main = [];
  const isolated = [];
  for (const c of m.content_scripts) (c.world === 'MAIN' ? main : isolated).push(...c.js);
  // The iPhone overlay right after core.js (it wraps SL.root before the rest use it), the
  // landscape and fullscreen helpers last.
  const at = isolated.indexOf('content/core.js');
  isolated.splice(at < 0 ? isolated.length : at + 1, 0, 'ios/ios-content.js');
  // Subtitles made from the sound: the app's recognizer in place of Chrome's offscreen page.
  isolated.splice(isolated.indexOf('content/made.js') + 1, 0, 'ios/ios-ears.js');
  const app = { version: pkg.version, main: main.concat('ios/ios-page.js'), content: isolated, bg: BG, feed: ['ios/feed/player.html', 'ios/feed/player.js', 'ios/feed/frame.js'], manifest: { name: m.name, short_name: m.short_name, version: m.version, manifest_version: 3 } };
  writeFileSync(join(out, 'ios', 'app.json'), JSON.stringify(app, null, 2) + '\n');
  // The Shorts feed (ios/web/feed) reads subtitle files and splits lines into words in the engine too.
  const FEED = ['content/parse.js', 'content/tokenize.js', 'ios/feed/channels.js', 'ios/feed/feed.js'];
  const scripts = BG.concat(FEED, 'ios/engine-app.js').map((f) => `<script src="../${f}"></script>`).join('\n');
  writeFileSync(
    join(out, 'ios', 'engine.html'),
    `<!doctype html>\n<!-- Generated by scripts/build.mjs: the extension's background, run by the iPhone app. -->\n<html><head><meta charset="utf-8"><title>Subling engine</title></head><body>\n${scripts}\n</body></html>\n`
  );
  if (target === 'mac') {
    // Subling for the Mac: the overlay page and the bridge to mpv. The bridge goes just before
    // content/main.js (it gives the player its stand-in <video> before main.js looks for one);
    // no iPhone overlay (touch sheets) there.
    cpSync(join(root, 'mac', 'web'), join(out, 'mac'), { recursive: true, filter: (p) => !/\.DS_Store$/.test(p) });
    const content = isolated.filter((f) => !['ios/ios-content.js', 'ios/ios-ears.js'].includes(f));
    const atMain = content.indexOf('content/main.js');
    content.splice(atMain < 0 ? content.length : atMain, 0, 'mac/flow.js', 'mac/mpv-glue.js');
    const mac = { version: pkg.version, main, content, overlay: 'mac/overlay.html' };
    writeFileSync(join(out, 'mac', 'app.json'), JSON.stringify(mac, null, 2) + '\n');
  }
  verify(out, target);
  console.log(`built ${target} -> ${out}`);
}
