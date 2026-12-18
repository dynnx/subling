// Checks a built extension folder (dist/chrome, dist/firefox, dist/safari, dist/app/Web): every file
// the manifest, an HTML page, a stylesheet or a script points to is there, every file there is used
// by something, and nothing else came along (tests, source maps, notes, editor and OS leftovers).
//   node scripts/check-build.mjs dist/chrome chrome
// scripts/build.mjs runs it on each target it builds and fails the build on a problem.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, dirname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentFiles, BOOT, LIST } from './content-files.mjs';

// Files that never belong in a build.
const JUNK = /(^|\/)\.[^/]*$|(^|\/)(Thumbs\.db|desktop\.ini)$|\.(map|md|zip|orig|rej|swp|bak|log|mjs|ts)$|~$|(^|\/)(test|tests|__tests__)\/|\.(test|spec)\.[a-z]+$/i;
// Chrome-only parts other targets leave out. Their code checks for the API first (api.offscreen).
const CHROME_ONLY = /^(offscreen|sidepanel|vendor)\//;
// Files the code asks for only where they exist: the app has no build.json (bg/background.js reads it
// for unpacked installs only).
const OPTIONAL = { app: /^build\.json$/, mac: /^build\.json$/ };
// A root-relative path to a packaged file, as getURL, tabs.create and offscreen.createDocument take them.
const PKG_PATH = /^(?:[A-Za-z0-9_-]+\/)+[A-Za-z0-9_.-]+\.(?:html|js|css|png|svg|json|wasm|woff2?)$/;

function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, base, out);
    else out.push(relative(base, p).split('\\').join('/'));
  }
  return out;
}

const local = (u) => u && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u);
const clean = (u) => u.replace(/[?#].*$/, '');

/** Every file `file` (a path in the build) points to: [{ path, how }], paths from the build's root. */
function refsOf(file, text) {
  const here = posix.dirname(file);
  const rel = (u) => posix.normalize(posix.join(here, clean(u)));
  const out = [];
  const add = (path, how) => out.push({ path, how });
  if (/\.html$/.test(file)) {
    for (const m of text.matchAll(/\s(?:src|href)\s*=\s*["']([^"']+)["']/gi)) if (local(m[1]) && clean(m[1])) add(rel(m[1]), m[0].trim());
  } else if (/\.css$/.test(file)) {
    for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)|@import\s+["']([^"']+)["']/g)) {
      const u = m[1] || m[2];
      if (local(u)) add(rel(u), m[0]);
    }
  } else if (/\.js$/.test(file)) {
    for (const m of text.matchAll(/importScripts\(([^)]*)\)/g)) for (const s of m[1].matchAll(/["']([^"']+)["']/g)) add(rel(s[1]), 'importScripts ' + s[1]);
    for (const m of text.matchAll(/(?:^|[\s;])import\s*(?:[\w{}*\s,]+from\s*)?["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/g)) {
      const u = m[1] || m[2];
      if (/^\.\.?\//.test(u)) add(rel(u), 'import ' + u);
    }
    // getURL('x/y.html#…'), getURL('build.json'): the literal start of the argument.
    for (const m of text.matchAll(/getURL\(\s*(["'`])([^"'`$]*)/g)) {
      const u = clean(m[2]);
      if (/\.[a-z0-9]+$/i.test(u)) add(u, 'getURL ' + m[2]);
    }
    // Any other literal that is a packaged path: openPage('home/home.html'), offscreen document urls…
    for (const m of text.matchAll(/["'`]([A-Za-z0-9_./-]+\.(?:html|js|css|png|svg|json))(?:#[^"'`]*)?["'`]/g)) {
      if (PKG_PATH.test(m[1])) add(m[1], 'literal ' + m[1]);
    }
  }
  return out;
}

/** Files the manifest names, paths from the build's root. */
function manifestRefs(m, dir) {
  const out = [];
  const add = (p, how) => p && out.push({ path: clean(String(p)).replace(/^\//, ''), how: 'manifest ' + how });
  for (const [k, v] of Object.entries(m.icons || {})) add(v, 'icons.' + k);
  const action = m.action || m.browser_action || {};
  add(action.default_popup, 'action.default_popup');
  const di = action.default_icon;
  if (typeof di === 'string') add(di, 'action.default_icon');
  else for (const [k, v] of Object.entries(di || {})) add(v, 'action.default_icon.' + k);
  add((m.options_ui || {}).page, 'options_ui.page');
  add(m.options_page, 'options_page');
  const bg = m.background || {};
  add(bg.service_worker, 'background.service_worker');
  add(bg.page, 'background.page');
  for (const s of bg.scripts || []) add(s, 'background.scripts');
  for (const c of m.content_scripts || []) for (const f of (c.js || []).concat(c.css || [])) add(f, 'content_scripts');
  // content/boot.js adds the files in content/load.json (scripts/content-files.mjs).
  if (dir && (m.content_scripts || []).some((c) => (c.js || []).includes(BOOT))) {
    add(LIST, 'content_scripts (boot.js)');
    try {
      for (const f of contentFiles(dir)) add(f, 'content/load.json');
    } catch {
      out.push({ path: LIST, how: 'manifest content_scripts (boot.js): unreadable' });
    }
  }
  for (const w of m.web_accessible_resources || []) for (const r of w.resources || (typeof w === 'string' ? [w] : [])) if (!/[*]/.test(r)) add(r, 'web_accessible_resources');
  for (const [k, v] of Object.entries(m.chrome_url_overrides || {})) add(v, 'chrome_url_overrides.' + k);
  add((m.side_panel || {}).default_path, 'side_panel');
  add((m.sidebar_action || {}).default_panel, 'sidebar_action');
  add(m.devtools_page, 'devtools_page');
  return out;
}

/**
 * Checks one built folder. target: chrome | firefox | safari | app | mac.
 * Returns { errors: [text], files: [paths] }; no errors means the build is complete and clean.
 */
export function checkBuild(dir, target) {
  const errors = [];
  if (!existsSync(dir)) return { errors: [`${dir} does not exist`], files: [] };
  const files = walk(dir).sort();
  const have = new Set(files);
  for (const f of files) if (JUNK.test(f)) errors.push(`${f}: does not belong in a build`);
  if (target !== 'chrome') for (const f of files) if (CHROME_ONLY.test(f)) errors.push(`${f}: Chrome only, should not be in the ${target} build`);

  let manifest = null;
  try {
    manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  } catch (e) {
    errors.push(`manifest.json: ${e.message}`);
  }
  // Start from what the browser (or, for the app, the iPhone app) loads; follow what each file names.
  const roots = manifest ? manifestRefs(manifest, dir).map((r) => ({ ...r, from: 'manifest.json' })) : [];
  roots.push({ path: 'manifest.json', how: 'the manifest', from: '' });
  if (have.has('build.json')) roots.push({ path: 'build.json', how: 'the build id', from: '' });
  if (target === 'mac') {
    // Subling for the Mac reads mac/app.json for the overlay's scripts and page.
    roots.push({ path: 'mac/app.json', how: 'the Mac app', from: '' });
    try {
      const mac = JSON.parse(readFileSync(join(dir, 'mac/app.json'), 'utf8'));
      for (const k of ['main', 'content']) for (const f of mac[k] || []) roots.push({ path: f, how: 'mac/app.json ' + k, from: 'mac/app.json' });
      if (mac.overlay) roots.push({ path: mac.overlay, how: 'mac/app.json overlay', from: 'mac/app.json' });
    } catch (e) {
      errors.push(`mac/app.json: ${e.message}`);
    }
  }
  if (target === 'app' || target === 'mac') {
    // ios/app.json: the script lists Swift reads; engine.html: the background, run by the app.
    roots.push({ path: 'ios/app.json', how: 'the app', from: '' }, { path: 'ios/engine.html', how: 'the app', from: '' }, { path: 'ios/shim.js', how: 'the app (injected by Swift)', from: '' });
    try {
      const app = JSON.parse(readFileSync(join(dir, 'ios/app.json'), 'utf8'));
      for (const k of ['main', 'content', 'bg', 'feed']) for (const f of app[k] || []) roots.push({ path: f, how: 'ios/app.json ' + k, from: 'ios/app.json' });
    } catch (e) {
      errors.push(`ios/app.json: ${e.message}`);
    }
  }
  const reached = new Set();
  const queue = roots.slice();
  while (queue.length) {
    const r = queue.shift();
    if (!have.has(r.path)) {
      const optional = (target !== 'chrome' && CHROME_ONLY.test(r.path)) || (OPTIONAL[target] && OPTIONAL[target].test(r.path));
      if (!optional) errors.push(`${r.from || 'build'}: ${r.how} -> ${r.path} is missing`);
      continue;
    }
    if (reached.has(r.path)) continue;
    reached.add(r.path);
    if (!/\.(html|css|js)$/.test(r.path)) continue;
    const text = readFileSync(join(dir, r.path), 'utf8');
    // Extension pages run under Manifest V3's script-src 'self': inline code never runs there.
    if (/\.html$/.test(r.path) && (/<script(?![^>]*\ssrc=)[^>]*>\s*\S/i.test(text) || /<[a-z][^>]*\son[a-z]+\s*=/i.test(text))) {
      errors.push(`${r.path}: inline script or on… handler, which the extension's Content Security Policy blocks`);
    }
    if (/^vendor\//.test(r.path)) continue; // other people's code: it loads what ears-ai.js tells it to
    for (const x of refsOf(r.path, text)) queue.push({ ...x, from: r.path });
  }
  for (const f of files) if (!reached.has(f) && !JUNK.test(f) && !/^vendor\/.*LICENSE/.test(f)) errors.push(`${f}: nothing uses it`);
  return { errors, files };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [dir, target = 'chrome'] = process.argv.slice(2);
  if (!dir) {
    console.error('usage: node scripts/check-build.mjs <built folder> [chrome|firefox|safari|app]');
    process.exit(2);
  }
  const { errors, files } = checkBuild(dir, target);
  for (const e of errors) console.error(`${target}: ${e}`);
  if (errors.length) process.exit(1);
  console.log(`${target}: ${files.length} files, all used, nothing missing (${relative(process.cwd(), dirname(join(dir, 'x'))) || dir})`);
}
